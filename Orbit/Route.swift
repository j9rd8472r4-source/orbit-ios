import SwiftUI

// Every screen you can push. Each tab owns a NavigationStack path; anything inside can call `navigate(route)`
// (e.g. a song's "Go to artist" menu item) without knowing which tab it is in.
enum Route: Hashable {
    case artist(String)
    case album(String)
    case chart(String, String)      // YouTube Music playlist id, title
    case playlist(Int)              // one of your playlists
    case liked
    case recent
}

private struct NavigateKey: EnvironmentKey {
    static let defaultValue: (Route) -> Void = { _ in }
}

extension EnvironmentValues {
    var navigate: (Route) -> Void {
        get { self[NavigateKey.self] }
        set { self[NavigateKey.self] = newValue }
    }
}

struct RouteView: View {
    let route: Route

    var body: some View {
        switch route {
        case .artist(let id):
            ArtistView(id: id)
        case .album(let id):
            AlbumView(id: id)
        case .chart(let id, let title):
            RemoteListView(title: title) { try await $0.call("playlistTracks", [.string(id)], as: [Track].self) }
        case .playlist(let id):
            PlaylistView(id: id)
        case .liked:
            RemoteListView(title: "Liked songs") { try await $0.call("likes", as: [Track].self) }
        case .recent:
            RemoteListView(title: "Recently played") { try await $0.call("recent", [.int(50)], as: [Track].self) }
        }
    }
}
