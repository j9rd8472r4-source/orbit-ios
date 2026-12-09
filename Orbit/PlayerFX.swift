#if SIGNAL
import UIKit
import WebKit

// Signal 3.0, the player half of the motion pack (approved designs in docs/research, HANDOFF "player-controls",
// "seek-speed", "sponsor-skip", "buffering"):
// - PlayerGlyph: the plain player icons (white, no discs, a 1 pt dark shadow; on = #FFFF00), drawn from the reference's
//   24-unit SVG paths so they match the previews exactly.
// - PlayerFXView: a see-through, touch-through web layer over the video that plays the chosen animations with the very
//   code the previews use (Web/fxlib.js through Web/player-fx.html). It makes no network requests and never touches the
//   audio session. Its only touches are the sponsor chip's (× and UNDO), inside `hot`.
enum PlayerGlyph {
    static let yellow = UIColor(red: 1, green: 1, blue: 0, alpha: 1)
    private static var cache: [String: UIImage] = [:]

    // a glyph drawn in the reference's 24 × 24 units, scaled to `size` points
    private static func make(_ key: String, _ size: CGFloat, _ draw: (CGContext) -> Void) -> UIImage {
        let k = "\(key)@\(Int((size * 10).rounded()))"
        if let i = cache[k] { return i }
        let i = UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { ctx in
            let c = ctx.cgContext
            c.scaleBy(x: size / 24, y: size / 24)
            c.setLineCap(.round); c.setLineJoin(.round)
            draw(c)
        }.withRenderingMode(.alwaysOriginal)
        cache[k] = i
        return i
    }
    private static func poly(_ c: CGContext, _ pts: [(CGFloat, CGFloat)], close: Bool = false) {
        c.move(to: CGPoint(x: pts[0].0, y: pts[0].1))
        for p in pts.dropFirst() { c.addLine(to: CGPoint(x: p.0, y: p.1)) }
        if close { c.closePath() }
    }
    // a filled triangle with a 1.5 round-joined outline (the reference's play, previous and next)
    private static func tri(_ c: CGContext, _ pts: [(CGFloat, CGFloat)], _ col: UIColor) {
        col.setFill(); col.setStroke(); c.setLineWidth(1.5)
        poly(c, pts, close: true); c.drawPath(using: .fillStroke)
    }
    private static func bar(_ c: CGContext, x: CGFloat, _ col: UIColor) {
        col.setStroke(); c.setLineWidth(2.6); poly(c, [(x, 5), (x, 19)]); c.strokePath()
    }

    static func play(_ size: CGFloat) -> UIImage { make("play", size) { tri($0, [(7, 4.5), (7, 19.5), (20, 12)], .white) } }
    static func pause(_ size: CGFloat) -> UIImage {
        make("pause", size) { c in
            UIColor.white.setFill()
            UIBezierPath(roundedRect: CGRect(x: 6, y: 4.5, width: 4.2, height: 15), cornerRadius: 1.2).fill()
            UIBezierPath(roundedRect: CGRect(x: 13.8, y: 4.5, width: 4.2, height: 15), cornerRadius: 1.2).fill()
        }
    }
    static func previous(_ size: CGFloat) -> UIImage { make("prev", size) { c in tri(c, [(19, 5), (9, 12), (19, 19)], .white); bar(c, x: 6, .white) } }
    static func next(_ size: CGFloat) -> UIImage { make("next", size) { c in tri(c, [(5, 5), (15, 12), (5, 19)], .white); bar(c, x: 18, .white) } }
    static func fullScreen(_ size: CGFloat, leave: Bool) -> UIImage {
        make(leave ? "fsOut" : "fsIn", size) { c in
            UIColor.white.setStroke(); c.setLineWidth(2.2)
            if leave {
                poly(c, [(4, 14), (10, 14), (10, 20)]); poly(c, [(20, 10), (14, 10), (14, 4)])
                poly(c, [(14, 10), (21, 3)]); poly(c, [(3, 21), (10, 14)])
            } else {
                poly(c, [(15, 3), (21, 3), (21, 9)]); poly(c, [(9, 21), (3, 21), (3, 15)])
                poly(c, [(21, 3), (14, 10)]); poly(c, [(3, 21), (10, 14)])
            }
            c.strokePath()
        }
    }
    // CC: outlined white when off; filled yellow with dark letters when on
    static func captions(_ size: CGFloat, on: Bool) -> UIImage {
        make(on ? "ccOn" : "ccOff", size) { c in
            let box = UIBezierPath(roundedRect: CGRect(x: 2, y: 5, width: 20, height: 14), cornerRadius: 3)
            box.lineWidth = 2
            let col: UIColor = on ? yellow : .white
            if on { col.setFill(); box.fill() }
            col.setStroke(); box.stroke()
            let font = UIFont.systemFont(ofSize: 8.6, weight: .heavy)
            let s = NSAttributedString(string: "CC", attributes: [.font: font, .foregroundColor: on ? UIColor(white: 0.063, alpha: 1) : UIColor.white])
            let w = s.size().width
            UIGraphicsPushContext(c)
            s.draw(at: CGPoint(x: 12 - w / 2, y: 15.6 - font.ascender))
            UIGraphicsPopContext()
        }
    }
    // Autoplay: play in a loop; on yellow, off white at 55% with a slash
    static func autoplay(_ size: CGFloat, on: Bool) -> UIImage {
        make(on ? "autoOn" : "autoOff", size) { c in
            let col: UIColor = on ? yellow : UIColor.white.withAlphaComponent(140 / 255)
            col.setStroke(); col.setFill(); c.setLineWidth(2)
            c.addArc(center: CGPoint(x: 12, y: 12), radius: 7.5, startAngle: 0, endAngle: .pi * 7 / 4, clockwise: false)
            c.strokePath()
            poly(c, [(18.6, 3.4), (18.6, 7.2), (14.8, 7.2)]); c.strokePath()
            poly(c, [(10, 8.6), (10, 15.4), (15.6, 12)], close: true); c.fillPath()
            if !on { UIColor.white.setStroke(); poly(c, [(4, 20), (20, 4)]); c.strokePath() }
        }
    }
    // the 1 pt dark shadow every player icon carries
    static func shadow(_ v: UIView) {
        v.layer.shadowColor = UIColor.black.cgColor
        v.layer.shadowOpacity = 0.67
        v.layer.shadowOffset = CGSize(width: 0, height: 1)
        v.layer.shadowRadius = 1.5
    }
}

// The choices from Settings › Look › Customisation (Web/motion.js sends them; WebShell "playerFx").
enum PlayerFXPrefs {
    static let defaults = ["pn": "warp", "pp": "hyper", "auto": "none", "cc": "none", "fs": "none",
                           "seek": "hyper", "spd": "ff", "sb": "tab", "buf": "streak"]
    static var chosen: [String: String] = [:]
    // Reduce Motion: None everywhere (icon swap only; the plain pills; the plain spinner)
    static func style(_ k: String) -> String {
        if UIAccessibility.isReduceMotionEnabled { return "none" }
        let s = chosen[k] ?? defaults[k] ?? "none"
        return s.range(of: "^[a-z]{2,12}$", options: .regularExpression) == nil ? "none" : s
    }
}

final class PlayerFXView: UIView {
    private var web: WKWebView?
    private(set) var ready = false
    var hot: CGRect = .null                                   // the sponsor chip, in this view's points
    var onMessage: ((String) -> Void)?                        // "keep" (×), "undo", "now" (tap the chip), "bufDone"
    private var sized = CGSize.zero

    private final class Relay: NSObject, WKScriptMessageHandler {
        weak var owner: PlayerFXView?
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            guard let b = m.body as? [String: Any], let t = b["t"] as? String else { return }
            owner?.received(t, b)
        }
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isOpaque = false
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    // Loaded the first time the player shows its controls (no cost at launch).
    func start() {
        guard web == nil, let url = Bundle.main.url(forResource: "player-fx", withExtension: "html", subdirectory: "Web") else { return }
        let cfg = WKWebViewConfiguration()
        let relay = Relay(); relay.owner = self
        cfg.userContentController.add(relay, name: "pfx")
        cfg.mediaTypesRequiringUserActionForPlayback = .all     // never any media: the audio session is left alone
        cfg.suppressesIncrementalRendering = false
        let w = WKWebView(frame: bounds, configuration: cfg)
        w.isOpaque = false; w.backgroundColor = .clear
        w.scrollView.backgroundColor = .clear; w.scrollView.isScrollEnabled = false
        w.scrollView.contentInsetAdjustmentBehavior = .never; w.scrollView.bounces = false
        w.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(w)
        web = w
        w.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    }

    private func received(_ t: String, _ b: [String: Any]) {
        switch t {
        case "ready": ready = true; sized = .zero; setNeedsLayout(); layoutIfNeeded(); onMessage?("ready")
        case "hot":
            if let x = b["x"] as? Double, let y = b["y"] as? Double, let w = b["w"] as? Double, let h = b["h"] as? Double {
                hot = CGRect(x: x, y: y, width: w, height: h).insetBy(dx: -6, dy: -6)
            } else { hot = .null }
        default: onMessage?(t)
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard ready, bounds.size != sized, bounds.width > 0 else { return }
        sized = bounds.size
        run("PFX.size(\(Double(bounds.width)),\(Double(bounds.height)))")
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard !hot.isNull, hot.contains(point) else { return nil }
        return super.hitTest(point, with: event)
    }

    func run(_ js: String) {
        guard ready, let web else { return }
        web.evaluateJavaScript("try{\(js)}catch(e){}", completionHandler: nil)
    }
    private static func n(_ v: CGFloat) -> String { String(format: "%.1f", Double(v)) }

    // a control's tap animation over its glyph (rect in this view); `on` is the state the tap turns it to
    func control(_ key: String, style: String, rect r: CGRect, size: CGFloat, on: Bool) {
        run("PFX.ctl('\(key)','\(style)',\(Self.n(r.midX)),\(Self.n(r.midY)),\(Self.n(size)),\(on))")
    }
    func controlKill() { run("PFX.ctlKill&&PFX.ctlKill()") }
    func seek(style: String, dir: Int, total: Int, first: Bool) { run("PFX.seek('\(style)',\(dir),\(total),\(first))") }
    func speed(style: String, on: Bool) { run(on ? "PFX.spdOn('\(style)')" : "PFX.spdOff()") }
    // the sponsor chip: right edge and centre in this view's points
    func sponsorCount(style: String, n: Int, right: CGFloat, midY: CGFloat, bar: (CGFloat, CGFloat)) {
        run("PFX.sbCount('\(style)',\(n),\(Self.n(right)),\(Self.n(midY)),\(Self.n(bar.0)),\(Self.n(bar.1)))")
    }
    func sponsorSkip(style: String, seconds: Int, right: CGFloat, midY: CGFloat, bar: (CGFloat, CGFloat), p0: Double, p1: Double) {
        run("PFX.sbSkip('\(style)',\(seconds),\(Self.n(right)),\(Self.n(midY)),\(Self.n(bar.0)),\(Self.n(bar.1)),\(p0),\(p1))")
    }
    func sponsorEnd() { hot = .null; run("PFX.sbEnd()") }
    func buffer(style: String, at p: CGPoint, size: CGFloat) { run("PFX.bufOn('\(style)',\(Self.n(p.x)),\(Self.n(p.y)),\(Self.n(size)))") }
    func bufferEnd(playing: Bool, show: Bool) { run("PFX.bufOff(\(playing),\(show))") }
    func bufferCancel() { run("PFX.bufKill()") }
}
#endif
