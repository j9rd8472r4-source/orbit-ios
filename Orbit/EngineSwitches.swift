import Foundation

// The parts of the engine that have gone wrong before, or cost battery, each with a value that can change while Orbit runs.
// Normal Orbit always uses the values below. Sputnik (the test app) can change them online or in its own panel, so a part
// that misbehaves can be switched off, or slowed down, without a new install.
enum Engine {
    enum Key: String, CaseIterable {
        case lockMotion        // moving Lock Screen pictures (6.1: the sound cut out while they were made)
        case lockPictures      // Orbit's own Lock Screen picture; off: the plain cover
        case leaveDelay        // seconds after leaving the app before Lock Screen pictures are made
        case slowClip          // a clip slower than this many seconds counts as slow; two of them end the moving ones
        case songReading       // reads songs for the pictures that move with the music
        case bandReading       // which instruments play
        case artistPictures    // photos and clips on artist pages made on the phone
        case nextSong          // finds the next songs ahead
        case backgroundSync    // syncs with the laptop while Orbit isn't on screen
        case haptics
        case youtubePlayer     // which player streams: 1 the hidden YouTube Music page, 0 Orbit's own, -1 as set in iOS Settings (next launch)
        case pushEvery         // milliseconds between player updates to the page
        case prepareDelay      // seconds after the first screen before the hidden player gets ready
        case downloads         // songs downloading at the same time, at most
    }
    static let table: [Key: (normal: Double, low: Double, high: Double)] = [
        .lockMotion: (1, 0, 1), .lockPictures: (1, 0, 1), .leaveDelay: (2, 0, 60), .slowClip: (3, 0.5, 30),
        .songReading: (1, 0, 1), .bandReading: (1, 0, 1), .artistPictures: (1, 0, 1), .nextSong: (1, 0, 1),
        .backgroundSync: (1, 0, 1), .haptics: (1, 0, 1), .youtubePlayer: (-1, -1, 1), .pushEvery: (60, 16, 1000),
        .prepareDelay: (2.5, 0, 30), .downloads: (4, 1, 4),
    ]
    #if SPUTNIK
    private static let lock = NSLock()
    private static var online = [String: Double](), mine = [String: Double]()
    static func set(online o: [String: Double]) { lock.lock(); online = o; lock.unlock() }
    static func set(mine m: [String: Double]) { lock.lock(); mine = m; lock.unlock() }
    private static func changed(_ k: String) -> Double? { lock.lock(); defer { lock.unlock() }; return mine[k] ?? online[k] }
    /// Everything that isn't normal, for the log and for the page (which may know settings this app doesn't).
    static var changes: [String: Double] { lock.lock(); defer { lock.unlock() }; return online.merging(mine) { $1 } }
    #endif
    static func value(_ k: Key) -> Double {
        let t = table[k]!
        #if SPUTNIK
        if let v = changed(k.rawValue), v.isFinite { return min(t.high, max(t.low, v)) }
        #endif
        return t.normal
    }
    static func on(_ k: Key) -> Bool { value(k) >= 0.5 }
}
