import SwiftUI

// The desktop app's palette (app.config.js `theme`, dark): ink, bone and signal red.
extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255)
    }
    static let orbitBg = Color(hex: 0x070707)
    static let orbitPanel = Color(hex: 0x0d0d0c)
    static let orbitPanel2 = Color(hex: 0x151514)
    static let orbitLine = Color(hex: 0x2b2a27)
    static let orbitText = Color(hex: 0xece6d6)
    static let orbitSub = Color(hex: 0xa29c8c)
    #if SIGNAL
    static let orbitAccent = Color(hex: 0xffff00)   // Signal 2.34 Dark Aerospace: the brand yellow (app.config.js signal.accent)
    #else
    static let orbitAccent = Color(hex: 0xff3322)
    #endif
    // Behind the screens while they load: Orbit is dark; the Videos app follows the device (light or dark).
    #if SIGNAL
    static let appBg = Color(hex: 0x080808)   // Signal 2.34: one theme, Dark Aerospace (the feed's #080808), whatever the phone's setting
    #elseif VIDEOS
    static let appBg = Color(UIColor.systemBackground)
    #else
    static let appBg = orbitBg
    #endif
}
