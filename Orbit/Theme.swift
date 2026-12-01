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
    static let orbitAccent = Color(hex: 0xffc21a)   // Signal 2.32 "Selective": the icon's yellow (app.config.js signal.accent)
    #else
    static let orbitAccent = Color(hex: 0xff3322)
    #endif
    // Behind the screens while they load: Orbit is dark; the Videos app follows the device (light or dark).
    #if VIDEOS
    static let appBg = Color(UIColor.systemBackground)
    #elseif SIGNAL
    static let appBg = Color(hex: 0x000000)   // 2.32: black behind the launch (the page then follows the phone)
    #else
    static let appBg = orbitBg
    #endif
}
