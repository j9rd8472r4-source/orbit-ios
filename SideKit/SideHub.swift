import CoreGraphics
import Foundation

// What the sides of the app share. Orbit (music), Signal (video) and Splashdown (Reddit) are separate modules that never see each
// other: they meet here. Everything runs on the main thread.
public enum SideID: String, CaseIterable { case orbit, signal, splashdown }

public enum SideCommand { case play, pause, toggle, next, previous, seek(Double) }

public final class SideHub {
    public static let shared = SideHub()
    private init() {}

    // MARK: One sound at a time

    // Whose sound it is. Orbit has it from the start, and gets it back when a video closes.
    public private(set) var sound: SideID = .orbit
    // How each side falls silent when another one starts.
    public var silence: [SideID: () -> Void] = [:]
    // Orbit writes the song back on the Lock Screen (the video that was there has closed).
    public var soundReturned: (() -> Void)?
    // The Lock Screen and headphones while Signal has the sound.
    public var videoRemote: ((SideCommand) -> Void)?

    // Called just before a side makes sound. The owner changes first, so nothing the silenced side does reaches the Lock Screen.
    public func claim(_ side: SideID) {
        guard sound != side else { return }
        sound = side
        for (other, stop) in silence where other != side { stop() }
    }
    public func release(_ side: SideID) {
        guard sound == side, side != .orbit else { return }
        sound = .orbit
        soundReturned?()
    }

    // MARK: The switch (Sides.swift)

    public var open: ((SideID, CGPoint) -> Void)?       // turn the app into a side, spreading from a point on the screen
    public var landscape: ((Bool) -> Void)?             // a full-screen video may turn the phone
    // The icons row in a page: { to, x, y }, x and y the middle of the icon in points.
    public func open(from message: [String: Any]) {
        guard let to = (message["to"] as? String).flatMap(SideID.init(rawValue:)) else { return }
        let n = { (key: String) in CGFloat((message[key] as? NSNumber)?.doubleValue ?? 0) }
        open?(to, CGPoint(x: n("x"), y: n("y")))
    }

    // MARK: The song, for the strip in Signal's and Splashdown's bottom bar

    public struct Song {
        public let title: String, artist: String, art: String, playing: Bool
        public let at: Double, length: Double           // seconds; the length is 0 while unknown
        private let since = Date()
        public init(title: String, artist: String, art: String, playing: Bool, at: Double, length: Double) {
            self.title = title; self.artist = artist; self.art = art; self.playing = playing; self.at = at; self.length = length
        }
        // Where the song is by now, without asking the player
        public var now: Double { playing ? at + Date().timeIntervalSince(since) : at }
        // The strips move their line by themselves, so only a real change is news: another song, play or pause, a jump
        func same(_ o: Song) -> Bool {
            title == o.title && artist == o.artist && art == o.art && playing == o.playing && abs(length - o.length) < 1 && abs(now - o.now) < 2
        }
    }
    // Orbit sets it with every state it sends to its page
    public var song: Song? {
        get { current }
        set {
            if let new = newValue, let old = current, new.same(old) { return }
            if newValue == nil, current == nil { return }
            current = newValue
            songChanged.values.forEach { $0() }
        }
    }
    private var current: Song?
    public var songChanged: [SideID: () -> Void] = [:]
    public var toggleSong: (() -> Void)?
    public var showSong: (() -> Void)?                  // Orbit, with its player open
}
