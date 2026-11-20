import Foundation

// Likes and playlists live in the PC's database (shared with the desktop app); this keeps a copy for the UI.
final class Library: ObservableObject {
    @Published private(set) var likedIds = Set<String>()
    @Published private(set) var playlists: [PlaylistSummary] = []
    private let server: Server

    init(server: Server) { self.server = server }

    @MainActor
    func refresh() async {
        if let ids = try? await server.call("likedIds", as: [String].self) { likedIds = Set(ids) }
        if let lists = try? await server.call("playlists", as: [PlaylistSummary].self) { playlists = lists }
    }

    func isLiked(_ track: Track) -> Bool { likedIds.contains(track.id) }

    // Shown at once; undone if the PC doesn't confirm.
    @MainActor
    func toggleLike(_ track: Track) async {
        let was = likedIds.contains(track.id)
        set(track.id, liked: !was)
        do {
            let now = try await server.call("toggleLike", [.track(track)], as: Bool.self)
            set(track.id, liked: now)
        } catch {
            set(track.id, liked: was)
        }
    }

    @MainActor
    func add(_ track: Track, to playlist: PlaylistSummary) async {
        try? await server.run("addToPlaylist", [.int(playlist.id), .track(track)])
        await refresh()
    }

    @MainActor
    func create(_ name: String) async {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        _ = try? await server.call("createPlaylist", [.string(clean)], as: Int.self)
        await refresh()
    }

    private func set(_ id: String, liked: Bool) {
        if liked { likedIds.insert(id) } else { likedIds.remove(id) }
    }
}
