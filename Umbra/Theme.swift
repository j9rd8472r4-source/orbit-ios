import UIKit

// Umbra's colours (same as the Windows app: ink, bone text, signal red accent).
enum Palette {
    static let ink = UIColor(hex: "#070707")!
    static let panel = UIColor(hex: "#0d0d0c")!
    static let panel2 = UIColor(hex: "#151514")!
    static let line = UIColor(hex: "#2b2a27")!
    static let bone = UIColor(hex: "#ece6d6")!
    static let sub = UIColor(hex: "#a29c8c")!
    static let dim = UIColor(hex: "#6c685e")!
    static let privatePurple = UIColor(hex: "#9b7bff")!
    static let defaultAccent = "#ff3322"
    static let defaultBackground = "#070707"

    static var accent: UIColor { UIColor(hex: Store.shared.state.theme.accent) ?? UIColor(hex: defaultAccent)! }
    static var background: UIColor { UIColor(hex: Store.shared.state.theme.background) ?? ink }
}

extension UIColor {
    convenience init?(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(red: CGFloat((v >> 16) & 0xff) / 255,
                  green: CGFloat((v >> 8) & 0xff) / 255,
                  blue: CGFloat(v & 0xff) / 255,
                  alpha: 1)
    }

    var hexString: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        func c(_ x: CGFloat) -> Int { Int((max(0, min(1, x)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", c(r), c(g), c(b))
    }

    /// True when white text reads better than dark text on this colour.
    var isDark: Bool {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        return (0.299 * r + 0.587 * g + 0.114 * b) < 0.6
    }
}

extension UIFont {
    static func condensed(_ size: CGFloat, _ weight: UIFont.Weight) -> UIFont {
        UIFont.systemFont(ofSize: size, weight: weight, width: .condensed)
    }
    static func mono(_ size: CGFloat, _ weight: UIFont.Weight = .semibold) -> UIFont {
        UIFont.monospacedSystemFont(ofSize: size, weight: weight)
    }
}
