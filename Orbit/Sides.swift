#if SIDES
import SideKit
import Signal
import Splashdown
import SwiftUI
import WebKit

// Magneto: one app with three sides. Orbit is the page underneath, always there, because it is also the player's own backend. Signal
// and Splashdown are made the first time you open them and lie on top. Turning to a side spreads it from the icon you tapped, in
// Orbit's blocks.
struct SideStage: UIViewRepresentable {
    let player: Player
    let backend: Backend
    @Binding var side: SideID

    func makeUIView(context: Context) -> SideStageView {
        let stage = SideStageView()
        stage.turned = { side = $0 }
        stage.connect(player, backend)
        return stage
    }
    func updateUIView(_ stage: SideStageView, context: Context) {}
}

final class SideStageView: UIView {
    var turned: ((SideID) -> Void)?
    private(set) var side: SideID = .orbit
    private var made: [SideID: UIView] = [:]
    private var turning = false
    private weak var tray: UIView?
    private weak var page: WKWebView?          // Orbit's
    private weak var backend: Backend?
    private let tap = UIImpactFeedbackGenerator(style: .light)

    // Over Orbit it lets every touch through.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        side == .orbit && !turning ? nil : super.hitTest(point, with: event)
    }

    // MARK: Who has the sound, and what the sides ask for

    func connect(_ player: Player, _ backend: Backend) {
        self.backend = backend
        let hub = SideHub.shared
        hub.open = { [weak self] side, point in self?.turn(to: side, from: point) }
        hub.landscape = { OrbitAppDelegate.allowLandscape($0) }
        hub.silence[.orbit] = { [weak player] in if let player, player.isPlaying || player.isLoading { player.pause() } }
        hub.soundReturned = { [weak player] in player?.updateNowPlaying() }
        hub.videoRemote = { SignalSide.shared.remote($0) }
        hub.toggleSong = { [weak player] in player?.toggle() }
        hub.showSong = { [weak self] in
            guard let self else { return }
            self.turn(to: .orbit, from: CGPoint(x: 120, y: self.bounds.height - 40))
            self.backend?.web?.evaluateJavaScript("window.openPlayer && openPlayer()", completionHandler: nil)
        }
    }

    private func view(of side: SideID) -> UIView? {
        if let v = made[side] { return v }
        let v: UIView
        switch side {
        case .orbit: return nil
        case .signal:
            v = SignalSide.shared.view
            SideHub.shared.silence[.signal] = { SignalSide.shared.silence() }
        case .splashdown:
            let s = SplashdownSide.shared
            v = s.view
            SideHub.shared.silence[.splashdown] = { SplashdownSide.shared.stopSound() }
            s.soundStarted = { SideHub.shared.claim(.splashdown) }
            s.landscape = { OrbitAppDelegate.allowLandscape($0) }
            s.openSwitch = { [weak self] rect in self?.showTray(under: rect) }
            s.toggleSong = { SideHub.shared.toggleSong?() }
            s.showSong = { SideHub.shared.showSong?() }
            let song: () -> Void = {
                guard let song = SideHub.shared.song else { return SplashdownSide.shared.noSong() }
                SplashdownSide.shared.song(title: song.title, artist: song.artist, art: song.art, playing: song.playing)
            }
            SideHub.shared.songChanged[.splashdown] = song
            song()
        }
        v.frame = bounds
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        v.isHidden = true
        addSubview(v)
        made[side] = v
        return v
    }

    private func tell(_ side: SideID, shown: Bool) {
        switch side {
        case .orbit:
            backend?.web?.scrollView.scrollsToTop = shown   // iOS goes to the top on a tap on the clock only if one view on screen asks for it
            backend?.web?.evaluateJavaScript("window.orbitCovered && window.orbitCovered(\(!shown))", completionHandler: nil)
        case .signal: SignalSide.shared.shown(shown)
        case .splashdown: SplashdownSide.shared.shown(shown)
        }
    }

    // MARK: Turning

    func turn(to next: SideID, from point: CGPoint) {
        hideTray()
        guard next != side, !turning, bounds.width > 0 else { return }
        tap.impactOccurred()
        let old = side, leaving = made[old], coming = view(of: next)
        endEditing(true); backend?.web?.endEditing(true)
        side = next
        turned?(next)
        tell(next, shown: true)
        coming?.isHidden = false
        if let coming { bringSubviewToFront(coming) }
        let done = { [weak self] in
            coming?.layer.mask = nil
            leaving?.layer.mask = nil
            leaving?.isHidden = true
            self?.turning = false
            self?.tell(old, shown: false)
        }
        guard !UIAccessibility.isReduceMotionEnabled, let moving = coming ?? leaving else { return done() }
        turning = true
        spread(moving, hole: coming == nil, from: point, tint: Self.tint(next), done: done)
    }

    private static func tint(_ side: SideID) -> UIColor {
        switch side {
        case .orbit: return UIColor(red: 1, green: 0x62 / 255, blue: 0x40 / 255, alpha: 1)
        case .signal: return UIColor(red: 1, green: 1, blue: 0, alpha: 1)
        case .splashdown: return UIColor(red: 1, green: 0xa0 / 255, blue: 0x2e / 255, alpha: 1)
        }
    }

    // A circle of 12-point blocks grows from the point, with a loose edge in the side's colour. The shapes are made beforehand and
    // the screen steps through them, so nothing of ours runs while it plays.
    private func spread(_ view: UIView, hole: Bool, from p: CGPoint, tint: UIColor, done: @escaping () -> Void) {
        let block: CGFloat = 12, steps = 26, w = bounds.width, h = bounds.height
        let far = hypot(max(p.x, w - p.x), max(p.y, h - p.y)) + 60
        var masks: [CGPath] = [], edges: [CGPath] = []
        for i in 0...steps {
            let k = CGFloat(i) / CGFloat(steps), r = far * (k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k))
            let mask = CGMutablePath(), edge = CGMutablePath()
            if hole { mask.addRect(bounds.insetBy(dx: -block, dy: -block)) }
            var row = 0
            for y in stride(from: CGFloat(0), to: h, by: block) {
                let dy = y + block / 2 - p.y
                if abs(dy) < r {
                    let half = (sqrt(r * r - dy * dy) / block).rounded() * block
                    if half > 0 { mask.addRect(CGRect(x: (p.x / block).rounded() * block - half, y: y, width: half * 2, height: block)) }
                }
                if abs(dy) < r + block {
                    var column = 0
                    for x in stride(from: CGFloat(0), to: w, by: block) {
                        let d = r - hypot(x + block / 2 - p.x, dy)
                        if d > -block, d < 46, CGFloat((column * 7 + row * 13) % 5) / 5 < 0.62 - d / 76 { edge.addRect(CGRect(x: x, y: y, width: block, height: block)) }
                        column += 1
                    }
                }
                row += 1
            }
            masks.append(mask); edges.append(edge)
        }
        let mask = CAShapeLayer(), edge = CAShapeLayer()
        mask.frame = bounds; mask.fillRule = hole ? .evenOdd : .nonZero; mask.path = masks[0]
        edge.frame = bounds; edge.fillColor = tint.cgColor; edge.path = edges[0]
        view.layer.mask = mask
        layer.addSublayer(edge)
        let play = { (paths: [CGPath]) -> CAKeyframeAnimation in
            let a = CAKeyframeAnimation(keyPath: "path")
            a.values = paths
            a.calculationMode = .discrete
            a.duration = 0.46
            a.fillMode = .forwards
            a.isRemovedOnCompletion = false
            return a
        }
        CATransaction.begin()
        CATransaction.setCompletionBlock { edge.removeFromSuperlayer(); done() }
        mask.add(play(masks), forKey: "spread")
        edge.add(play(edges), forKey: "spread")
        CATransaction.commit()
    }

    // MARK: The tray under Splashdown's icon (its page has no room for a row of three)

    private func showTray(under rect: CGRect) {
        guard tray == nil else { return hideTray() }
        let size: CGFloat = 56, pad: CGFloat = 6
        let back = UIControl(frame: bounds)
        back.addAction(UIAction { [weak self] _ in self?.hideTray() }, for: .touchUpInside)
        back.accessibilityLabel = "Close"
        let box = UIView(frame: CGRect(x: max(8, min(rect.minX - pad, bounds.width - size * 3 - pad * 2 - 8)), y: rect.maxY + 8, width: size * 3 + pad * 2, height: size + pad * 2))
        box.backgroundColor = UIColor(red: 0x24 / 255, green: 0x18 / 255, blue: 0x0c / 255, alpha: 1)
        for (i, side) in SideID.allCases.enumerated() {
            let b = UIButton(type: .custom)
            b.frame = CGRect(x: pad + CGFloat(i) * size, y: pad, width: size, height: size)
            b.setImage(Self.mark(side), for: .normal)
            b.accessibilityLabel = side.rawValue.capitalized
            b.isSelected = side == self.side
            if side == self.side {
                let line = UIView(frame: CGRect(x: 8, y: size - 4, width: size - 16, height: 4))
                line.backgroundColor = UIColor(red: 0xf3 / 255, green: 0xef / 255, blue: 0xe6 / 255, alpha: 1)
                line.isUserInteractionEnabled = false
                b.addSubview(line)
            }
            b.addAction(UIAction { [weak self, weak b] _ in
                guard let self, let b else { return }
                self.turn(to: side, from: b.convert(CGPoint(x: b.bounds.midX, y: b.bounds.midY), to: self))
            }, for: .touchUpInside)
            box.addSubview(b)
        }
        back.addSubview(box)
        back.alpha = 0
        addSubview(back)
        tray = back
        UIView.animate(withDuration: 0.12) { back.alpha = 1 }
    }
    private func hideTray() {
        guard let old = tray else { return }
        tray = nil
        old.isUserInteractionEnabled = false
        UIView.animate(withDuration: 0.12, animations: { old.alpha = 0 }, completion: { _ in old.removeFromSuperview() })
    }
    // The same pictures as the pages' icons row (Web/sides-*.png), drawn at 40 points.
    private static func mark(_ side: SideID) -> UIImage? {
        guard let url = Bundle.main.url(forResource: "sides-\(side.rawValue)", withExtension: "png", subdirectory: "Web"),
              let image = UIImage(contentsOfFile: url.path) else { return nil }
        let size = CGSize(width: 40, height: 40)
        return UIGraphicsImageRenderer(size: size).image { _ in
            let r = CGRect(origin: .zero, size: size)
            UIBezierPath(roundedRect: r, cornerRadius: 9).addClip()
            image.draw(in: r)
        }
    }
}
#endif
