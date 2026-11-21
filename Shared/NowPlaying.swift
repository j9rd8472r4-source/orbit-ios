import Foundation

// What the home-screen widgets show, written by the app (Player.swift) into the app group both share: the song, whether it
// is playing, what's next, and the cover as a file (the widget never goes online). If the app group isn't available
// (a signing setup without it), `container` is nil and the widgets show the Orbit poster instead.
struct NowPlaying: Codable {
    struct Song: Codable { var title: String; var artist: String }
    var title: String
    var artist: String
    var album: String?
    var playing: Bool
    var upNext: [Song]
    var at: Date

    static let group = "group.app.orbit.test"
    static var container: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) }
    static var artFile: URL? { container?.appendingPathComponent("nowplaying.jpg") }
    private static var file: URL? { container?.appendingPathComponent("nowplaying.json") }

    static func load() -> NowPlaying? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(NowPlaying.self, from: data)
    }

    func save() {
        guard let file = Self.file, let data = try? JSONEncoder().encode(self) else { return }
        try? data.write(to: file, options: .atomic)
    }
}
