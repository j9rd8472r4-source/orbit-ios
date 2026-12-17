import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif
#if canImport(AppIntents)
import AppIntents
#endif

// The Orbit Live Activity's data (Lock Screen and Dynamic Island), shared by the app (Orbit/LiveActivity.swift starts and
// updates it from Player) and the widget extension (OrbitWidget/OrbitLiveActivity.swift draws it). Kept small: ActivityKit
// allows 4 KB per update, so the cover travels as a file in the app group (NowPlaying.cover(for:)), never in the state.
struct OrbitPlaybackState: Codable, Hashable {
    var title: String
    var artist: String
    var trackId: String
    var playing: Bool
    var start: Date        // playing: when the song was at 0:00, so the system draws progress and the clock with no updates
    var position: Double   // paused: where it stopped
    var duration: Double   // 0: unknown (no bar)
    var cover: Bool        // the cover for trackId is in the app group
    var tint: UInt32       // the cover's most vivid colour, 0xRRGGBB (Orbit red until the cover is in)

    var end: Date { start.addingTimeInterval(max(1, duration)) }
    var fraction: Double { duration > 0 ? min(1, max(0, position / duration)) : 0 }
}

#if canImport(ActivityKit)
@available(iOS 16.1, *)
struct OrbitPlaybackAttributes: ActivityAttributes {
    typealias ContentState = OrbitPlaybackState
}
#endif

// The Live Activity's buttons (iOS 17+) run inside the app's process (iOS wakes it if needed) and land in Player, which
// sets the handler; the widget extension never runs them. Lock Screen, Control Center and AirPods keep using
// MPRemoteCommandCenter, as before.
enum OrbitRemote {
    enum Command { case toggle, next, previous, play, pause }
    static var handler: ((Command) -> Bool)?   // false: nothing to act on (no song loaded)
    // Orbit 5.0: a button or Siri can wake Orbit from nothing (CarPlay, the watch); its player is made a moment after
    // launch, so wait for it (up to 3 s) instead of dropping the press. nil: Orbit never got ready; false: no song loaded.
    @discardableResult
    static func run(_ command: Command) async -> Bool? {
        for _ in 0..<30 {
            let done = await MainActor.run { () -> Bool? in
                guard let h = handler else { return nil }
                return h(command)
            }
            if let done { return done }
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return nil
    }
}

#if canImport(AppIntents)
@available(iOS 17.0, *)
struct OrbitToggleIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Play or pause"
    init() {}
    func perform() async throws -> some IntentResult { await OrbitRemote.run(.toggle); return .result() }
}

@available(iOS 17.0, *)
struct OrbitNextIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Next song"
    init() {}
    func perform() async throws -> some IntentResult { await OrbitRemote.run(.next); return .result() }
}

@available(iOS 17.0, *)
struct OrbitPreviousIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Previous song"
    init() {}
    func perform() async throws -> some IntentResult { await OrbitRemote.run(.previous); return .result() }
}
#endif
